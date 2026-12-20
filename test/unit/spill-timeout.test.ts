import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { applySpillPolicy, gcDirectory } from "../../src/core/spill.js";
import { HarnessTimeoutError, runWithTimeout } from "../../src/core/timeout.js";
import { executeBoundedCommand } from "../../src/core/verify.js";

describe("spill & timeout & bounded command", () => {
  it("spills oversized output with head/tail preview and preserves 100% verbatim bytes on disk", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ahar-spill-"));
    try {
      const big = `START_MARKER\n${"line of noisy log output 1234567890\n".repeat(1500)}END_ERROR_MARKER`;
      const res = applySpillPolicy(big, {
        maxInlineChars: 2000,
        spillRoot: tmp,
        namespace: "test-proj",
        suggestedName: "build.log",
      });
      assert.equal(res.spilled, true);
      assert.ok(res.ref);
      assert.ok(res.text.length <= 2000);
      assert.ok(res.text.includes("START_MARKER"));
      assert.ok(res.text.includes("END_ERROR_MARKER"));
      assert.ok(res.text.includes(res.ref.locator));
      assert.equal(fs.readFileSync(res.ref.locator, "utf8"), big);

      // GC removes old spill files when retentionDays = 0
      const cleaned = gcDirectory(tmp, 0, Date.now() + 1000);
      assert.equal(cleaned.removedFiles, 1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("distinguishes own scoped timeout from upstream caller abort", async () => {
    await assert.rejects(
      () =>
        runWithTimeout(40, undefined, async (sig) => {
          await new Promise((resolve) => {
            const t = setTimeout(resolve, 400);
            sig?.addEventListener("abort", () => {
              clearTimeout(t);
              resolve(undefined);
            });
          });
        }),
      (err: unknown) => err instanceof HarnessTimeoutError && err.code === "HARNESS_TIMEOUT",
    );

    const upstream = new AbortController();
    setTimeout(() => upstream.abort(new Error("caller-cancelled")), 20);
    let caught: unknown;
    try {
      await runWithTimeout(5000, upstream.signal, async (sig) => {
        await new Promise((_res, rej) => {
          sig?.addEventListener("abort", () => rej(sig.reason));
        });
      });
    } catch (e) {
      caught = e;
    }
    assert.ok(!(caught instanceof HarnessTimeoutError));
  });

  it("terminates slow shell commands on timeout and returns exit 124", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ahar-cmd-"));
    try {
      const cmd = `"${process.execPath}" -e "setTimeout(() => console.log('done'), 5000)"`;
      const res = await executeBoundedCommand(cmd, {
        cwd: tmp,
        timeoutMs: 200,
        spillRoot: path.join(tmp, ".agents", "spills"),
        namespace: tmp,
      });
      assert.equal(res.timedOut, true);
      assert.equal(res.exitCode, 124);
      assert.ok(res.spill.text.includes("HARNESS_TIMEOUT"));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
