import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  coerceBoundaryArgs,
  trimMembershipDebris,
  validateWithFieldErrors,
  type ObjectSchema,
} from "../../src/core/heal.js";

const SAMPLE_SCHEMA: ObjectSchema = {
  fields: {
    kind: { type: "string", enum: ["error", "fix", "verify"], required: true },
    limit: { type: "integer" },
    redact: { type: "boolean" },
    cursor: { type: "string", nullable: true },
    tags: { type: "array", itemsType: "string" },
    summary: { type: "string", required: true, freeText: true },
  },
};

describe("heal (clean-room boundary coercion)", () => {
  it("passes well-formed arguments through untouched with identical reference", () => {
    const clean = {
      kind: "fix",
      limit: 15,
      redact: true,
      cursor: null,
      tags: ["win32"],
      summary: '":quoted:" `free` text',
    };
    const res = coerceBoundaryArgs(clean, SAMPLE_SCHEMA);
    assert.equal(res.value, clean);
    assert.deepEqual(res.healedFields, []);
  });

  it("heals double-encoded JSON scalars/arrays/null and strips debris ONLY on enum fields", () => {
    const messy = {
      kind: '":fix"',
      limit: "25",
      redact: "true",
      cursor: "null",
      tags: '["windows", "fs"]',
      summary: '":do_not_strip_free_text:"',
    };
    const res = validateWithFieldErrors(messy, SAMPLE_SCHEMA);
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.data.kind, "fix");
      assert.equal(res.data.limit, 25);
      assert.equal(res.data.redact, true);
      assert.equal(res.data.cursor, null);
      assert.deepEqual(res.data.tags, ["windows", "fs"]);
      assert.equal(res.data.summary, '":do_not_strip_free_text:"');
      assert.equal(res.healedFields.length, 5);
    }

    assert.equal(trimMembershipDebris(" ` : 'verify' ` "), "verify");
  });

  it("reports clear field-named errors with allowed enum options on invalid input", () => {
    const bad = {
      kind: "bogus",
      limit: "not-a-number",
    };
    const res = validateWithFieldErrors(bad, SAMPLE_SCHEMA);
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.ok(res.errors.some((e) => e.includes('"kind"') && e.includes('"fix"')));
      assert.ok(res.errors.some((e) => e.includes('"limit"') && e.includes("integer")));
      assert.ok(res.errors.some((e) => e.includes('"summary"')));
    }
  });
});
