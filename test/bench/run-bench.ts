import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { handleHookEvent } from "../../src/adapters/hooks.js";
import { readBundledSkillAssets } from "../../src/adapters/skill-installer.js";
import { observeToolCall, validateGuardConfig, type GuardState } from "../../src/core/guard.js";
import { validateWithFieldErrors, type ObjectSchema } from "../../src/core/heal.js";
import { queryHistory } from "../../src/core/history.js";
import { appendLedgerEntry, LEDGER_REL } from "../../src/core/ledger.js";
import {
  DEFAULT_PROFILE_TEMPLATE,
  renderPointerBlock,
  writeProfile,
} from "../../src/core/profile.js";
import { applyReflectionDraft } from "../../src/core/reflect.js";
import { applySpillPolicy } from "../../src/core/spill.js";
import {
  POINTER_MAX_CHARS,
  PROFILE_MAX_CHARS,
  SKILL_MAX_CHARS,
} from "../../src/core/types.js";
import { MCP_TOOLS } from "../../src/mcp/server.js";

function approxTokens(chars: number): number {
  return Math.ceil(chars / 4);
}

function main(): void {
  const report: Record<string, unknown> = {};

  // 0. Static overhead budgets
  const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
  };
  const runtimeDeps = Object.keys(pkg.dependencies ?? {}).length;
  const { skillMd } = readBundledSkillAssets();
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(skillMd)?.[1] ?? "";
  const pointer = renderPointerBlock();
  const mcpSchemaChars = JSON.stringify(MCP_TOOLS).length;

  assert.equal(runtimeDeps, 0, "Runtime dependencies must be 0");
  assert.ok(fm.length <= 280, `Skill frontmatter ${fm.length} > 280`);
  assert.ok(pointer.length <= POINTER_MAX_CHARS, `Pointer ${pointer.length} > ${POINTER_MAX_CHARS}`);
  assert.ok(skillMd.length <= SKILL_MAX_CHARS, `SKILL.md ${skillMd.length} > ${SKILL_MAX_CHARS}`);
  assert.ok(mcpSchemaChars <= 1600, `MCP schema ${mcpSchemaChars} > 1600`);

  report.staticOverhead = {
    runtimeDeps,
    skillFrontmatterChars: fm.length,
    skillFrontmatterApproxTokens: approxTokens(fm.length),
    pointerChars: pointer.length,
    pointerApproxTokens: approxTokens(pointer.length),
    defaultProfileChars: DEFAULT_PROFILE_TEMPLATE.length,
    profileHardCapChars: PROFILE_MAX_CHARS,
    skillBodyChars: skillMd.length,
    mcpSchemaChars,
    mcpSchemaApproxTokens: approxTokens(mcpSchemaChars),
  };

  // 1. Argument Heal & Debris Strip benchmark (20 malformed payloads)
  const schema: ObjectSchema = {
    fields: {
      kind: { type: "string", enum: ["error", "fix", "verify", "lesson"], required: true },
      scope: { type: "string", enum: ["invariant", "domain", "workspace"] },
      limit: { type: "integer" },
      redact: { type: "boolean" },
      cursor: { type: "string", nullable: true },
      tags: { type: "array", itemsType: "string" },
      summary: { type: "string", required: true, freeText: true },
    },
  };

  const malformedCases: Record<string, unknown>[] = [
    { kind: '"fix"', summary: 'Keep ":literal"' },
    { kind: '":error"', summary: "Check `backticks`" },
    { kind: " `verify` ", summary: 'Keep "quotes"' },
    { kind: "':lesson'", summary: "Plain summary" },
    { kind: "fix", scope: '"invariant"', summary: "s5" },
    { kind: "fix", scope: '":domain"', summary: "s6" },
    { kind: "fix", scope: "`workspace`", summary: "s7" },
    { kind: "fix", limit: "15", summary: "s8" },
    { kind: "fix", limit: "50", summary: "s9" },
    { kind: "fix", redact: "true", summary: "s10" },
    { kind: "fix", redact: "false", summary: "s11" },
    { kind: "fix", cursor: "null", summary: "s12" },
    { kind: "fix", tags: '["a","b"]', summary: "s13" },
    { kind: '"verify"', limit: "10", redact: "true", summary: "s14" },
    { kind: '":fix"', tags: '["win32"]', cursor: "null", summary: "s15" },
    { kind: " 'error' ", scope: '"workspace"', summary: "s16" },
    { kind: '"lesson"', scope: '":invariant"', summary: "s17" },
    { kind: "fix", limit: "0", redact: "false", summary: "s18" },
    { kind: '":verify"', tags: "[]", summary: "s19" },
    { kind: " `fix` ", scope: " 'domain' ", limit: "5", summary: '":keep_me:"' },
  ];

  let healedPass = 0;
  let freeTextCorrupted = 0;
  for (const c of malformedCases) {
    const origSummary = c.summary;
    const res = validateWithFieldErrors(c, schema);
    if (res.ok) {
      healedPass++;
      if (res.data.summary !== origSummary) freeTextCorrupted++;
    }
  }
  const healRatePct = Math.round((healedPass / malformedCases.length) * 100);
  assert.ok(healRatePct >= 90, `Heal rate ${healRatePct}% < 90%`);
  assert.equal(freeTextCorrupted, 0, "Free text must never be mutated");
  report.argumentHeal = {
    cases: malformedCases.length,
    healed: healedPass,
    healRatePct,
    freeTextCorrupted,
  };

  // 2. Repeat-tool loop guard accuracy & hook p95 latency
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ahar-bench-"));
  try {
    const guardCfg = validateGuardConfig();
    let st: GuardState | null = null;
    const firedCounts: number[] = [];
    for (let i = 1; i <= 9; i++) {
      // Interleave excluded bookkeeping call between every attempt
      st = observeToolCall(st, { toolName: "todo_write", args: { step: i } }, guardCfg).nextState;
      const obs = observeToolCall(st, { toolName: "run_command", args: { cmd: "npm test" } }, guardCfg);
      st = obs.nextState;
      if (obs.decision.reminder) firedCounts.push(obs.decision.count);
    }
    assert.deepEqual(firedCounts, [3, 5, 8]);

    // Valid polling loop with restartCountAfter -> 0 false reminders
    let pollState: GuardState | null = null;
    let falsePositives = 0;
    for (let i = 0; i < 6; i++) {
      const a = observeToolCall(pollState, { toolName: "check_status", args: { id: 1 } }, guardCfg);
      pollState = a.nextState;
      if (a.decision.reminder) falsePositives++;
      const b = observeToolCall(pollState, { toolName: "wait_agent", args: { id: 1 }, isError: false }, guardCfg);
      pollState = b.nextState;
      if (b.decision.reminder) falsePositives++;
    }
    assert.equal(falsePositives, 0);

    // Measure in-process hook latency across 50 events
    const latencies: number[] = [];
    for (let i = 0; i < 50; i++) {
      const payload = JSON.stringify({
        hook_event_name: "PostToolUse",
        session_id: "bench-s1",
        tool_name: "Bash",
        tool_input: { command: `echo ${i}` },
      });
      const t0 = performance.now();
      handleHookEvent("codex", payload, tmp);
      latencies.push(performance.now() - t0);
    }
    latencies.sort((a, b) => a - b);
    const hookP95Ms = Number(latencies[Math.floor(latencies.length * 0.95)]!.toFixed(2));
    assert.ok(hookP95Ms < 30, `Hook p95 latency ${hookP95Ms}ms >= 30ms`);
    report.loopGuard = {
      thresholdsFired: firedCounts,
      pollingFalsePositives: falsePositives,
      hookP95Ms,
    };

    // 3. Spill compression benchmark (250 KB & 1.5 MB noisy logs)
    const spillRoot = path.join(tmp, ".agents", "spills");
    const log250k = `BUILD_START\n${"info compiling module src/component/item.ts ok\n".repeat(5500)}FATAL_ERROR: missing export\n`;
    const log1500k = `TEST_START\n${"PASS test/unit/case-row-long-description-line.test.ts\n".repeat(28000)}FAIL test/e2e/final.test.ts\n`;
    const sp1 = applySpillPolicy(log250k, {
      maxInlineChars: 16000,
      spillRoot,
      namespace: "bench",
      suggestedName: "build-250k.log",
    });
    const sp2 = applySpillPolicy(log1500k, {
      maxInlineChars: 16000,
      spillRoot,
      namespace: "bench",
      suggestedName: "test-1500k.log",
    });
    const red1 = Number(((1 - sp1.text.length / log250k.length) * 100).toFixed(2));
    const red2 = Number(((1 - sp2.text.length / log1500k.length) * 100).toFixed(2));
    assert.ok(red1 >= 90, `250KB spill reduction ${red1}% < 90%`);
    assert.ok(red2 >= 95, `1.5MB spill reduction ${red2}% < 95%`);
    assert.equal(fs.readFileSync(sp1.ref!.locator, "utf8"), log250k);
    assert.equal(fs.readFileSync(sp2.ref!.locator, "utf8"), log1500k);
    report.spillSavings = {
      log250kBytes: Buffer.byteLength(log250k),
      log250kInlineChars: sp1.text.length,
      log250kReductionPct: red1,
      log1500kBytes: Buffer.byteLength(log1500k),
      log1500kInlineChars: sp2.text.length,
      log1500kReductionPct: red2,
    };

    // 4. History query speed & token savings on 10,000-line JSONL ledger
    const ledgerPath = path.join(tmp, LEDGER_REL);
    fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
    const lines: string[] = [];
    const baseMs = Date.now() - 10_000_000;
    for (let i = 0; i < 10_000; i++) {
      lines.push(
        JSON.stringify({
          v: 1,
          id: `hl_bench_${i}`,
          ts: new Date(baseMs + i * 1000).toISOString(),
          kind: i % 5 === 0 ? "fix" : "note",
          agent: "antigravity",
          scope: "workspace",
          summary:
            i % 1000 === 0
              ? `Resolved Win32 EPERM rename retry race #${i}`
              : `Routine build step checkpoint number ${i} across workspace`,
          files: [`src/mod_${i % 20}.ts`],
        }),
      );
    }
    const rawLedgerText = `${lines.join("\n")}\n`;
    fs.writeFileSync(ledgerPath, rawLedgerText, "utf8");

    const t0 = performance.now();
    const qRes = queryHistory({
      projectRoot: tmp,
      query: "Win32 EPERM",
      sources: ["ledger"],
      limit: 15,
      maxChars: 4000,
    });
    const historyMs = Number((performance.now() - t0).toFixed(2));
    const qSerialized = JSON.stringify(qRes);
    const historyReductionPct = Number(
      ((1 - qSerialized.length / rawLedgerText.length) * 100).toFixed(2),
    );
    assert.equal(qRes.hits.length, 10);
    assert.ok(historyMs < 150, `10k history query took ${historyMs}ms >= 150ms`);
    assert.ok(historyReductionPct >= 95, `History token reduction ${historyReductionPct}% < 95%`);
    report.historyQuery = {
      ledgerLines: 10_000,
      rawLedgerBytes: Buffer.byteLength(rawLedgerText),
      queryResultChars: qSerialized.length,
      tokenReductionPct: historyReductionPct,
      latencyMs: historyMs,
    };

    // 5. Reflection precision benchmark
    const refDir = path.join(tmp, "reflect-repo");
    fs.mkdirSync(refDir, { recursive: true });
    writeProfile(refDir, DEFAULT_PROFILE_TEMPLATE);
    const realEntry = appendLedgerEntry(refDir, {
      kind: "fix",
      scope: "invariant",
      summary: "Real verified fix",
    }).entry;

    const badDrafts = [
      {
        label: "fabricated_ref",
        promote: false,
        draft: {
          scope: "invariant",
          cue: "When running tests",
          rule: "Check exit code explicitly",
          verdict: "helped",
          confidence: "high",
          evidence: { ref: "hl_fake_9999" },
        },
      },
      {
        label: "platitude",
        promote: false,
        draft: {
          scope: "invariant",
          cue: "Any edit",
          rule: "Be careful.",
          verdict: "helped",
          confidence: "high",
          evidence: { ref: realEntry.id },
        },
      },
      {
        label: "confounded_promote",
        promote: true,
        draft: {
          scope: "invariant",
          cue: "Refactor",
          rule: "Isolate one change at a time",
          verdict: "confounded",
          confidence: "medium",
          evidence: { ref: realEntry.id },
        },
      },
      {
        label: "no_evidence",
        promote: false,
        draft: {
          scope: "invariant",
          cue: "Always",
          rule: "Run lint after edit",
          verdict: "helped",
          confidence: "high",
        },
      },
    ];

    let badRejected = 0;
    for (const item of badDrafts) {
      try {
        applyReflectionDraft(refDir, item.draft, { promote: item.promote });
      } catch {
        badRejected++;
      }
    }
    assert.equal(badRejected, badDrafts.length, "All invalid/confounded drafts must be rejected");
    report.reflectionPrecision = {
      invalidOrConfoundedCases: badDrafts.length,
      rejected: badRejected,
      falseAcceptancePct: 0,
    };

    console.log(JSON.stringify({ ok: true, report }, null, 2));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

main();
