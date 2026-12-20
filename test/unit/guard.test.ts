import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  handleHookEvent,
  installProjectHooks,
  validateHooksDocument,
} from "../../src/adapters/hooks.js";
import {
  canonicalizeArgs,
  observeToolCall,
  validateGuardConfig,
  type GuardState,
} from "../../src/core/guard.js";

describe("guard (repeat-tool loop reminder & hooks)", () => {
  it("canonicalizes object keys recursively regardless of key order", () => {
    assert.equal(
      canonicalizeArgs({ b: 2, a: { y: 1, x: 0 } }),
      canonicalizeArgs({ a: { x: 0, y: 1 }, b: 2 }),
    );
  });

  it("fires gentle reminder at 3 and detailed at 5 and 8, transparent across excluded bookkeeping tools", () => {
    const cfg = validateGuardConfig();
    let state: GuardState | null = null;

    const steps = [
      { toolName: "grep", args: { q: "foo", path: "src" } }, // 1
      { toolName: "todo_write", args: { items: [1] } }, // excluded: transparent!
      { toolName: "grep", args: { path: "src", q: "foo" } }, // 2
      { toolName: "grep", args: { q: "foo", path: "src" } }, // 3 -> gentle
      { toolName: "grep", args: { q: "foo", path: "src" } }, // 4
      { toolName: "grep", args: { q: "foo", path: "src" } }, // 5 -> detailed
      { toolName: "grep", args: { q: "foo", path: "src" } }, // 6
      { toolName: "grep", args: { q: "foo", path: "src" } }, // 7
      { toolName: "grep", args: { q: "foo", path: "src" } }, // 8 -> detailed
      { toolName: "grep", args: { q: "foo", path: "src" } }, // 9 -> silent past max
    ];

    const reminders: { idx: number; tier?: string }[] = [];
    for (let i = 0; i < steps.length; i++) {
      const r = observeToolCall(state, steps[i]!, cfg);
      state = r.nextState;
      if (r.decision.reminder) {
        reminders.push({ idx: i, tier: r.decision.tier });
      }
    }

    assert.deepEqual(reminders, [
      { idx: 3, tier: "gentle" },
      { idx: 5, tier: "detailed" },
      { idx: 8, tier: "detailed" },
    ]);
  });

  it("resets chain on successful restartCountAfter tool, but counts failed calls", () => {
    const cfg = validateGuardConfig();
    let state: GuardState | null = null;

    state = observeToolCall(state, { toolName: "status", args: { id: 1 } }, cfg).nextState;
    state = observeToolCall(state, { toolName: "status", args: { id: 1 } }, cfg).nextState;
    // Successful wait resets chain
    state = observeToolCall(state, { toolName: "wait_agent", args: { id: 1 }, isError: false }, cfg).nextState;
    assert.equal(state, null);

    // Failed wait_agent DOES count and eventually reminds at 3
    let lastReminder: string | undefined;
    for (let i = 0; i < 3; i++) {
      const r = observeToolCall(state, { toolName: "wait_agent", args: { id: "bad" }, isError: true }, cfg);
      state = r.nextState;
      lastReminder = r.decision.reminder;
    }
    assert.ok(lastReminder && lastReminder.includes("repeating"));
  });

  it("fails loud on invalid thresholds config", () => {
    assert.throws(() => validateGuardConfig({ thresholds: [] }));
    assert.throws(() => validateGuardConfig({ thresholds: [1, 3] }));
    assert.throws(() => validateGuardConfig({ thresholds: [3, 3] }));
  });

  it("installs valid hooks JSON and handles PostToolUse + UserPromptSubmit reset", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ahar-hooks-"));
    try {
      const actions = installProjectHooks({
        projectRoot: tmp,
        agents: ["claude", "codex"],
      });
      assert.equal(actions.length, 2);
      const codexDoc = JSON.parse(
        fs.readFileSync(path.join(tmp, ".codex", "hooks.json"), "utf8"),
      );
      assert.deepEqual(validateHooksDocument(codexDoc), []);

      // 3 identical PostToolUse calls trigger gentle reminder
      const ev = JSON.stringify({
        hook_event_name: "PostToolUse",
        session_id: "s1",
        tool_name: "Bash",
        tool_input: { command: "npm test" },
      });
      assert.equal(handleHookEvent("codex", ev, tmp).reminder, undefined);
      assert.equal(handleHookEvent("codex", ev, tmp).reminder, undefined);
      const third = handleHookEvent("codex", ev, tmp);
      assert.ok(third.reminder);
      assert.ok(third.stdoutJson.hookSpecificOutput);

      // UserPromptSubmit resets chain
      handleHookEvent(
        "codex",
        JSON.stringify({ hook_event_name: "UserPromptSubmit", session_id: "s1" }),
        tmp,
      );
      assert.equal(handleHookEvent("codex", ev, tmp).reminder, undefined);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
