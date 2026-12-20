import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

const CLI = path.resolve("dist/cli/index.js");

function runCli(args: string[], cwd: string, fakeHome: string): string {
  return execFileSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      AGENT_HARNESS_HOME: fakeHome,
    },
  });
}

describe("CLI install & uninstall E2E", () => {
  it("installs everything with --with-pointer --with-hooks --with-mcp and cleanly reverts without touching user content", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ahar-inst-"));
    const fakeHome = path.join(tmp, "home");
    const repo = path.join(tmp, "repo");
    fs.mkdirSync(path.join(fakeHome, ".gemini", "config"), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, ".codex"), { recursive: true });
    fs.mkdirSync(path.join(fakeHome, ".claude"), { recursive: true });
    fs.mkdirSync(path.join(repo, ".git"), { recursive: true });

    try {
      // Seed pre-existing user files that MUST survive install + uninstall intact
      const userGeminiMd = "# My Global Rules\n\nKeep answers concise.\n";
      fs.writeFileSync(
        path.join(fakeHome, ".gemini", "config", "GEMINI.md"),
        userGeminiMd,
      );
      const userMcpCfg = {
        mcpServers: {
          "my-other-server": { command: "echo", args: ["ok"] },
        },
      };
      fs.writeFileSync(
        path.join(fakeHome, ".gemini", "config", "mcp_config.json"),
        `${JSON.stringify(userMcpCfg, null, 2)}\n`,
      );
      const userCodexToml = 'model = "o3"\n\n[mcp_servers.other]\ncommand = "echo"\n';
      fs.writeFileSync(
        path.join(fakeHome, ".codex", "config.toml"),
        userCodexToml,
      );

      const userAgentsMd = "# Repo Instructions\n\nUse TypeScript strict mode.\n";
      fs.writeFileSync(path.join(repo, "AGENTS.md"), userAgentsMd);
      fs.writeFileSync(path.join(repo, ".gitignore"), "node_modules/\ndist/\n");
      fs.mkdirSync(path.join(repo, ".claude"), { recursive: true });
      fs.writeFileSync(
        path.join(repo, ".claude", "settings.json"),
        JSON.stringify(
          {
            theme: "dark",
            hooks: {
              PostToolUse: [
                {
                  matcher: "Write",
                  hooks: [{ type: "command", command: "echo user-hook" }],
                },
              ],
            },
          },
          null,
          2,
        ),
      );

      // 1. Install all layers
      const inst = JSON.parse(
        runCli(
          [
            "install",
            "--agents",
            "antigravity,codex,claude,cursor",
            "--with-pointer",
            "--with-hooks",
            "--with-mcp",
            "--json",
          ],
          repo,
          fakeHome,
        ),
      ) as { ok: boolean; scope: { global: boolean; project: boolean } };
      assert.equal(inst.ok, true);
      assert.equal(inst.scope.global, true);
      assert.equal(inst.scope.project, true);

      // Verify installed artifacts exist
      assert.equal(
        fs.existsSync(
          path.join(fakeHome, ".gemini", "config", "skills", "agent-harness", "SKILL.md"),
        ),
        true,
      );
      assert.equal(fs.existsSync(path.join(repo, ".agents", "HARNESS_PROFILE.md")), true);
      assert.equal(fs.existsSync(path.join(repo, ".codex", "hooks.json")), true);
      assert.equal(fs.existsSync(path.join(repo, ".cursor", "rules", "agent-harness.mdc")), true);

      // 2. Dry-run uninstall must not touch disk
      const dryUn = JSON.parse(
        runCli(["uninstall", "--dry-run", "--json"], repo, fakeHome),
      ) as { dryRun: boolean; actions: unknown[] };
      assert.equal(dryUn.dryRun, true);
      assert.ok(dryUn.actions.length >= 8);
      assert.equal(fs.existsSync(path.join(repo, ".agents", "HARNESS_PROFILE.md")), true);

      // 3. Uninstall with --keep-data preserves profile & ledger while reverting everything else
      runCli(["uninstall", "--keep-data"], repo, fakeHome);
      assert.equal(fs.existsSync(path.join(repo, ".agents", "HARNESS_PROFILE.md")), true);
      assert.equal(fs.existsSync(path.join(repo, ".agents", "harness-ledger.jsonl")), true);
      assert.equal(
        fs.existsSync(
          path.join(fakeHome, ".gemini", "config", "skills", "agent-harness"),
        ),
        false,
      );
      assert.equal(fs.existsSync(path.join(repo, ".codex", "hooks.json")), false);
      assert.equal(fs.existsSync(path.join(repo, ".cursor", "rules", "agent-harness.mdc")), false);

      // Verify user files preserved cleanly without our blocks/entries
      assert.equal(
        fs.readFileSync(path.join(fakeHome, ".gemini", "config", "GEMINI.md"), "utf8"),
        userGeminiMd,
      );
      assert.equal(
        fs.readFileSync(path.join(repo, "AGENTS.md"), "utf8"),
        userAgentsMd,
      );
      assert.equal(
        fs.readFileSync(path.join(repo, ".gitignore"), "utf8"),
        "node_modules/\ndist/\n",
      );

      const agyMcpAfter = JSON.parse(
        fs.readFileSync(
          path.join(fakeHome, ".gemini", "config", "mcp_config.json"),
          "utf8",
        ),
      ) as { mcpServers: Record<string, unknown> };
      assert.ok(agyMcpAfter.mcpServers["my-other-server"]);
      assert.equal(agyMcpAfter.mcpServers["agent-harness"], undefined);

      const codexTomlAfter = fs.readFileSync(
        path.join(fakeHome, ".codex", "config.toml"),
        "utf8",
      );
      assert.ok(codexTomlAfter.includes("[mcp_servers.other]"));
      assert.ok(!codexTomlAfter.includes("[mcp_servers.agent-harness]"));

      const claudeSettingsAfter = JSON.parse(
        fs.readFileSync(path.join(repo, ".claude", "settings.json"), "utf8"),
      ) as { theme: string; hooks: { PostToolUse: { hooks: { command: string }[] }[] } };
      assert.equal(claudeSettingsAfter.theme, "dark");
      assert.equal(claudeSettingsAfter.hooks.PostToolUse.length, 1);
      assert.equal(
        claudeSettingsAfter.hooks.PostToolUse[0]!.hooks[0]!.command,
        "echo user-hook",
      );

      // 4. Full uninstall removes remaining project .agents/ data & empty dir
      runCli(["uninstall"], repo, fakeHome);
      assert.equal(fs.existsSync(path.join(repo, ".agents")), false);

      // 5. Running uninstall again is idempotent (0 actions)
      const again = JSON.parse(
        runCli(["uninstall", "--json"], repo, fakeHome),
      ) as { actions: unknown[] };
      assert.equal(again.actions.length, 0);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("auto-skips project init when run outside a project repo (zero flags)", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ahar-nonproj-"));
    const fakeHome = path.join(tmp, "home");
    const scratchDir = path.join(tmp, "random-folder");
    fs.mkdirSync(path.join(fakeHome, ".gemini", "config"), { recursive: true });
    fs.mkdirSync(scratchDir, { recursive: true });

    try {
      const res = JSON.parse(
        runCli(["install", "--json"], scratchDir, fakeHome),
      ) as { scope: { global: boolean; project: boolean } };
      assert.equal(res.scope.global, true);
      assert.equal(res.scope.project, false);
      assert.equal(fs.existsSync(path.join(scratchDir, ".agents")), false);
      assert.equal(
        fs.existsSync(
          path.join(fakeHome, ".gemini", "config", "skills", "agent-harness", "SKILL.md"),
        ),
        true,
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
