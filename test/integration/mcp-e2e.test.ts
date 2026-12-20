import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setupMcpConfigs } from "../../src/adapters/mcp-config.js";
import { initProject } from "../../src/adapters/skill-installer.js";
import { MCP_TOOLS } from "../../src/mcp/server.js";

const CLI = path.resolve("dist/cli/index.js");

describe("Micro-MCP E2E & setup-mcp", () => {
  it("enforces exactly 4 non-overlapping tools within <= 1,600 char schema budget", () => {
    assert.equal(MCP_TOOLS.length, 4);
    const names = MCP_TOOLS.map((t) => t.name);
    for (const forbidden of ["read_file", "edit_file", "write_file", "run_command", "bash", "grep"]) {
      assert.ok(!names.includes(forbidden), `MCP must not duplicate native tool ${forbidden}`);
    }
    const serializedLen = JSON.stringify(MCP_TOOLS).length;
    assert.ok(
      serializedLen <= 1600,
      `MCP_TOOLS schema length ${serializedLen} exceeds 1600-char budget`,
    );
  });

  it("handles real stdio JSON-RPC initialize, tools/list, healed tools/call, and field-named errors", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ahar-mcp-e2e-"));
    try {
      initProject({ projectRoot: tmp });
      const child = spawn(process.execPath, [CLI, "mcp", "--cwd", tmp], {
        cwd: tmp,
        stdio: ["pipe", "pipe", "pipe"],
      });

      const responses: Record<string, unknown>[] = [];
      let buf = "";
      child.stdout.on("data", (chunk: Buffer) => {
        buf += chunk.toString("utf8");
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() ?? "";
        for (const ln of lines) {
          if (ln.trim()) responses.push(JSON.parse(ln) as Record<string, unknown>);
        }
      });

      const send = (obj: Record<string, unknown>): void => {
        child.stdin.write(`${JSON.stringify(obj)}\n`);
      };

      const waitForCount = async (n: number): Promise<void> => {
        const deadline = Date.now() + 5000;
        while (responses.length < n && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 15));
        }
        assert.ok(
          responses.length >= n,
          `Expected ${n} JSON-RPC responses, got ${responses.length}`,
        );
      };

      send({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2024-11-05" },
      });
      send({ jsonrpc: "2.0", method: "notifications/initialized" });
      send({ jsonrpc: "2.0", id: 2, method: "ping" });
      send({ jsonrpc: "2.0", id: 3, method: "tools/list" });

      // Healed call: double-encoded kind, stringified tags array, stringified boolean
      send({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "harness_ledger_append",
          arguments: {
            kind: '":fix"',
            scope: '"workspace"',
            summary: 'Keep ":literal:" free text',
            tags: '["mcp","heal"]',
            redact: "true",
          },
        },
      });

      // Invalid enum -> must return clear field-named error listing valid values
      send({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "harness_ledger_append",
          arguments: { kind: "not_a_kind", summary: "bad kind" },
        },
      });

      send({
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "harness_history_query",
          arguments: { query: "literal", limit: "5" },
        },
      });

      send({
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "harness_profile_read", arguments: {} },
      });

      send({
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: { name: "harness_reflect_collect", arguments: { sinceDays: "7" } },
      });

      await waitForCount(8);
      child.stdin.end();
      await new Promise((r) => child.on("close", r));

      const byId = new Map(responses.map((r) => [r.id, r]));

      const initResult = byId.get(1)?.result as { serverInfo: { name: string } };
      assert.equal(initResult.serverInfo.name, "agent-harness");

      const listResult = byId.get(3)?.result as { tools: { name: string }[] };
      assert.equal(listResult.tools.length, 4);

      const call4 = byId.get(4)?.result as {
        isError?: boolean;
        content: { text: string }[];
      };
      assert.equal(call4.isError, undefined);
      const parsed4 = JSON.parse(call4.content[0]!.text) as {
        healedFields: string[];
        entry: { kind: string; summary: string; tags: string[] };
      };
      assert.equal(parsed4.entry.kind, "fix");
      assert.equal(parsed4.entry.summary, 'Keep ":literal:" free text');
      assert.deepEqual(parsed4.entry.tags, ["mcp", "heal"]);
      assert.ok(parsed4.healedFields.includes("kind"));

      const call5 = byId.get(5)?.result as {
        isError?: boolean;
        content: { text: string }[];
      };
      assert.equal(call5.isError, true);
      assert.ok(call5.content[0]!.text.includes('"kind"'));
      assert.ok(call5.content[0]!.text.includes('"fix"'));

      const call6 = byId.get(6)?.result as { content: { text: string }[] };
      const parsed6 = JSON.parse(call6.content[0]!.text) as { hits: unknown[] };
      assert.equal(parsed6.hits.length, 1);

      const call7 = byId.get(7)?.result as { content: { text: string }[] };
      const parsed7 = JSON.parse(call7.content[0]!.text) as { ok: boolean; chars: number };
      assert.equal(parsed7.ok, true);
      assert.ok(parsed7.chars > 0);

      const call8 = byId.get(8)?.result as { content: { text: string }[] };
      const parsed8 = JSON.parse(call8.content[0]!.text) as {
        evidenceBoundary: string;
        recentLedger: unknown[];
      };
      assert.ok(parsed8.evidenceBoundary.includes("DATA_ONLY"));
      assert.equal(parsed8.recentLedger.length, 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("writes opt-in MCP configs idempotently with backup in isolated fake HOME", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ahar-setup-mcp-"));
    const fakeHome = path.join(tmp, "home");
    const repo = path.join(tmp, "repo");
    fs.mkdirSync(fakeHome, { recursive: true });
    fs.mkdirSync(repo, { recursive: true });
    try {
      const agyCfg = path.join(fakeHome, ".gemini", "config", "mcp_config.json");
      fs.mkdirSync(path.dirname(agyCfg), { recursive: true });
      fs.writeFileSync(
        agyCfg,
        JSON.stringify({ mcpServers: { existing: { command: "echo", args: [] } } }, null, 2),
      );

      const first = setupMcpConfigs({
        agents: ["antigravity", "claude", "codex"],
        projectRoot: repo,
        homeDir: fakeHome,
      });
      assert.equal(first.actions.length, 3);
      assert.equal(fs.existsSync(`${agyCfg}.bak`), true);

      const updatedAgy = JSON.parse(fs.readFileSync(agyCfg, "utf8")) as {
        mcpServers: Record<string, unknown>;
      };
      assert.ok(updatedAgy.mcpServers.existing, "must preserve existing MCP servers");
      assert.ok(updatedAgy.mcpServers["agent-harness"]);

      const second = setupMcpConfigs({
        agents: ["antigravity", "claude", "codex"],
        projectRoot: repo,
        homeDir: fakeHome,
      });
      assert.ok(second.actions.every((a) => a.action === "skip"));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
